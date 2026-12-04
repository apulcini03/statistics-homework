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
const set=async values=>{for(const [key,value]of Object.entries(values))await browser.set('interarrival-'+key,value);};
const generate=async values=>{await set(values);await browser.click('interarrival-generate');};
const defaults={rate:2,sampleSize:5000,seed:42,binCount:30};
const near=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=1e-10*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const snapshot=()=>browser.evaluate(`(()=>{const r=PoissonQuadratic.lastInterarrivalResult;return{
  parameters:{rate:r.rate,sampleSize:r.sampleSize,seed:r.seed,binCount:r.binCount},summary:r.summary,distance:r.distance,
  sample:r.sample.slice(0,10),last:r.sample.at(-1),area:r.histogram.area,range:r.histogram.upper,tail:r.theoreticalTail,
  jumps:r.ecdf.points.length,mode:r.mode,censored:r.censored,
  charts:typeof Chart==='undefined'?null:['interarrival-density-chart','interarrival-cdf-chart'].map(id=>{const c=Chart.getChart(id);return c?{
    id:c.id,labels:c.data.datasets.map(d=>d.label),lengths:c.data.datasets.map(d=>d.data.length),xMax:c.options.scales.x.max,
    titles:[c.options.scales.x.title.text,c.options.scales.y.title.text],stepped:c.data.datasets[0].stepped||false,
    finite:c.data.datasets.every((_,n)=>c.getDatasetMeta(n).data.every(p=>p.skip||Number.isFinite(p.x)&&Number.isFinite(p.y)))}:null;})};})()`);
const poisson=()=>browser.evaluate(`({result:JSON.stringify(PoissonQuadratic.lastResult),table:document.getElementById('poisson-events-body').textContent,
  panel:document.getElementById('poisson-statistics').textContent,id:typeof Chart==='undefined'?null:Chart.getChart('poisson-count-chart')?.id})`);
const sampleState=()=>browser.evaluate('JSON.stringify(PoissonQuadratic.lastInterarrivalResult)');
async function coherent(){
  const a=await snapshot();assert.equal(a.mode,'fixed-sample');assert.equal(a.censored,false);near(a.area,1);assert.equal(a.range,a.summary.maximum);
  for(const key of ['size','mean','variance','standardDeviation','minimum','maximum','theoreticalMean','theoreticalVariance','theoreticalStandardDeviation','relativeMeanError','relativeVarianceError']){
    const output=await text('interarrival-stat-'+key);if(a.summary[key]===null)assert.equal(output,'Undefined');else near(Number(output),a.summary[key]);
  }
  for(const key of ['D','dPlus','dMinus'])near(Number(await text('interarrival-stat-'+key)),a.distance[key]);
  assert.doesNotMatch(await text('interarrival-statistics'),/NaN|Infinity/);assert.match(await text('interarrival-interpretation'),/not a p-value/);
  if(a.charts){
    for(const c of a.charts){if(!c)continue;assert.equal(c.finite,true);assert.equal(c.xMax,a.range);}
    if(a.charts.every(Boolean)){
      assert.deepEqual(a.charts[0].titles,['Interarrival time','Density']);assert.deepEqual(a.charts[1].titles,['Interarrival time','Cumulative probability']);
      assert.deepEqual(a.charts[0].lengths,[a.parameters.binCount,501]);assert.deepEqual(a.charts[1].lengths,[a.jumps+1,501]);assert.equal(a.charts[1].stepped,'before');
      assert.equal(await browser.evaluate(`(()=>{const r=PoissonQuadratic.lastInterarrivalResult,h=Chart.getChart('interarrival-density-chart'),c=Chart.getChart('interarrival-cdf-chart');return h.data.datasets[0].data.every((p,i)=>p.x===r.histogram.bins[i].lower+r.histogram.bins[i].width/2&&p.y===r.histogram.bins[i].density)&&
        h.data.datasets[1].data.every(p=>p.y===PoissonQuadratic.exponentialPDF(r.rate,p.x))&&
        c.data.datasets[1].data.every(p=>p.y===PoissonQuadratic.exponentialCDF(r.rate,p.x))&&
        c.data.datasets[0].data.slice(1).every((p,i)=>p.x===r.ecdf.points[i].x&&p.y===r.ecdf.points[i].right);})()`),true);
    }
  }
  return a;
}
test('HW9 interarrival UI: initial uncensored sample, real moments and descriptive D',async()=>{
  await browser.waitFor("typeof Chart==='function'&&!!Chart.getChart('interarrival-cdf-chart')");
  const a=await coherent();assert.deepEqual(a.parameters,defaults);near(a.summary.mean,.49823639127700176);near(a.summary.variance,.24112703378059794);
  assert.equal(a.summary.theoreticalMean,.5);assert.equal(a.summary.theoreticalVariance,.25);near(a.distance.D,.007669837430119508);
  assert.equal(await browser.evaluate("Object.values(Chart.instances).filter(c=>!c.canvas.id.startsWith('arrival-')&&c.canvas.id!=='quadratic-chart').length"),3);assert.match(await text('interarrival-active'),/no censored observations/);
  assert.match(await text('interarrival-range'),/No observations or ECDF jumps are omitted/);assert.ok(a.tail>0);
});
test('HW9 histogram rendering: actual bar edges match bin intervals and preserve unit density area',async()=>{
  const values=await browser.evaluate(`(()=>{const r=PoissonQuadratic.lastInterarrivalResult,c=Chart.getChart('interarrival-density-chart');return c.getDatasetMeta(0).data.map((bar,i)=>({
    left:bar.x-bar.width/2,right:bar.x+bar.width/2,wantLeft:c.scales.x.getPixelForValue(r.histogram.bins[i].lower),wantRight:c.scales.x.getPixelForValue(r.histogram.bins[i].upper)}));})()`);
  for(const b of values){assert.ok(Math.abs(b.left-b.wantLeft)<1e-6);assert.ok(Math.abs(b.right-b.wantRight)<1e-6);}
});
test('HW9 ECDF rendering: actual geometry has only horizontal/vertical segments at observed values',async()=>{
  const value=await browser.evaluate(`(()=>{const c=Chart.getChart('interarrival-cdf-chart'),m=c.getDatasetMeta(0),ops=[];
    m.dataset.path({moveTo:(x,y)=>ops.push({x,y}),lineTo:(x,y)=>ops.push({x,y}),closePath:()=>{}});
    let jumps=0;for(let i=1;i<ops.length;i++){const a=ops[i-1],b=ops[i];if(a.x!==b.x&&a.y!==b.y)return false;
      if(a.y!==b.y){jumps++;if(Math.abs(b.x-m.data[jumps].x)>1e-8)return false;}}
    return jumps===PoissonQuadratic.lastInterarrivalResult.ecdf.points.length;})()`);
  assert.equal(value,true);
});
test('HW9 sample controls: repeatability, rate scaling, size/bins changes and exact reset',async()=>{
  const before=await sampleState(),p=await poisson();await generate(defaults);assert.equal(await sampleState(),before);
  const base=await snapshot();await generate({rate:4});const scaled=await coherent();near(scaled.summary.mean,base.summary.mean/2);near(scaled.summary.variance,base.summary.variance/4);
  await generate({rate:2,sampleSize:1000,seed:17,binCount:12});const changed=await coherent();assert.equal(changed.summary.size,1000);assert.equal(changed.parameters.binCount,12);
  assert.notDeepEqual(changed.sample,base.sample);await browser.click('interarrival-reset');assert.equal(await sampleState(),before);assert.deepEqual(await poisson(),p);
});
test('HW9 invalid sample controls: inert edits and all invalid parameters preserve sample, charts and Poisson results',async()=>{
  const previous=await snapshot(),sample=await sampleState(),p=await poisson();await set({seed:17});assert.deepEqual(await snapshot(),previous);
  for(const values of [{rate:0},{rate:-1},{rate:'1e309'},{rate:2,sampleSize:0},{sampleSize:50001},{sampleSize:1.5},
    {sampleSize:5000,seed:-1},{seed:2**32},{seed:1.5},{seed:''},{seed:42,binCount:0},{binCount:201},{binCount:1.5}]){
    await generate(values);assert.deepEqual(await snapshot(),previous);assert.equal(await sampleState(),sample);assert.deepEqual(await poisson(),p);
    assert.match(await text('interarrival-feedback'),/previous valid sample is unchanged/);
  }
  await browser.click('interarrival-reset');
});
test('HW9 singleton and extreme allowed rates: undefined sample variance, finite curves and correct scale',async()=>{
  for(const parameters of [{rate:2,sampleSize:1,seed:42,binCount:1},{rate:1e-6,sampleSize:1000,seed:42,binCount:30},{rate:1e6,sampleSize:1000,seed:42,binCount:200}]){
    await generate(parameters);const a=await coherent();assert.equal(a.summary.size,parameters.sampleSize);near(a.summary.theoreticalMean,1/parameters.rate);
    if(parameters.sampleSize===1){assert.equal(a.summary.variance,null);assert.equal(a.summary.standardDeviation,null);assert.match(await text('interarrival-interpretation'),/M − 1 = 0/);}
  }
  await browser.click('interarrival-reset');
});
test('HW9 resets are isolated: either experiment preserves the other data, panels and chart identities',async()=>{
  const sample=await sampleState(),charts=(await snapshot()).charts;
  await browser.set('poisson-seed',17);await browser.click('poisson-run');assert.equal(await sampleState(),sample);assert.deepEqual((await snapshot()).charts,charts);
  await browser.click('poisson-reset');assert.equal(await sampleState(),sample);const paths=await poisson();
  await generate({seed:17});assert.deepEqual(await poisson(),paths);await browser.click('interarrival-reset');assert.deepEqual(await poisson(),paths);
  assert.equal(await browser.evaluate("Object.values(Chart.instances).filter(c=>!c.canvas.id.startsWith('arrival-')&&c.canvas.id!=='quadratic-chart').length"),3);
});
test('HW9 concurrent runs and cancellation: separate revisions prevent stale or cross-experiment commits',async()=>{
  const previous=await sampleState(),p=await poisson(),ids=(await snapshot()).charts;
  await set({sampleSize:50000});await browser.evaluate(`(async()=>{document.getElementById('interarrival-form').requestSubmit();await new Promise(r=>setTimeout(r,0));
    const e=document.getElementById('interarrival-seed');e.value='17';e.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,30));})()`);
  assert.equal(await sampleState(),previous);assert.deepEqual(await poisson(),p);assert.deepEqual((await snapshot()).charts,ids);
  await set({sampleSize:20000,seed:17});await browser.set('poisson-pathCount',1000);await browser.set('poisson-seed',17);
  await browser.evaluate("document.getElementById('poisson-form').requestSubmit();document.getElementById('interarrival-form').requestSubmit();void 0");
  await browser.waitFor("!document.getElementById('poisson-run').disabled&&!document.getElementById('interarrival-generate').disabled");
  assert.equal((await coherent()).summary.size,20000);assert.equal(await browser.evaluate('PoissonQuadratic.lastResult.pathCount'),1000);
  await browser.click('poisson-reset');await browser.click('interarrival-reset');
});
test('HW9 maximum sample: all 50000 observations and every ECDF jump survive repeated rendering',async()=>{
  await generate({sampleSize:50000,binCount:200});const a=await coherent();assert.equal(a.summary.size,50000);assert.equal(a.charts[1].lengths[0],a.jumps+1);
  assert.equal(await browser.evaluate('PoissonQuadratic.lastInterarrivalResult.sample.length'),50000);assert.equal(await browser.evaluate("Object.values(Chart.instances).filter(c=>!c.canvas.id.startsWith('arrival-')&&c.canvas.id!=='quadratic-chart').length"),3);
  await generate({sampleSize:50,binCount:5});await coherent();assert.equal(await browser.evaluate("Object.values(Chart.instances).filter(c=>!c.canvas.id.startsWith('arrival-')&&c.canvas.id!=='quadratic-chart').length"),3);await browser.click('interarrival-reset');
});
test('HW9 interarrival chart failure: numeric comparisons survive and only owned chart instances are destroyed',async()=>{
  const p=await poisson();await browser.evaluate("window.savedInterarrivalChart=Chart;window.Chart=class extends savedInterarrivalChart{constructor(...a){super(...a);throw Error('Controlled interarrival chart failure');}};void 0");
  await browser.click('interarrival-reset');const a=await coherent();assert.deepEqual(a.charts,[null,null]);assert.match(await text('interarrival-density-warning'),/Controlled interarrival/);
  assert.equal(await browser.evaluate("Object.values(Chart.instances).filter(c=>!c.canvas.id.startsWith('arrival-')&&c.canvas.id!=='quadratic-chart').length"),1);assert.deepEqual(await poisson(),p);
  await browser.evaluate('window.Chart=window.savedInterarrivalChart;delete window.savedInterarrivalChart;void 0');await browser.click('interarrival-reset');assert.equal(await browser.evaluate("Object.values(Chart.instances).filter(c=>!c.canvas.id.startsWith('arrival-')&&c.canvas.id!=='quadratic-chart').length"),3);
});
test('HW9 interarrival CDN fallback: all numerical results and both experiments work without Chart.js',async()=>{
  await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*cdn.jsdelivr.net*']});await openPage();
  assert.equal(await browser.evaluate('typeof Chart'),'undefined');assert.equal((await coherent()).charts,null);
  await generate({sampleSize:1000,seed:17});await coherent();assert.match(await text('interarrival-cdf-warning'),/Chart.js is unavailable/);
  await browser.set('poisson-seed',17);await browser.click('poisson-run');const before=await sampleState();await browser.click('poisson-reset');assert.equal(await sampleState(),before);
  await browser.click('interarrival-reset');near((await coherent()).summary.mean,.49823639127700176);
  await browser.send('Network.setBlockedURLs',{urls:[]});await openPage();await browser.waitFor("typeof Chart==='function'&&Object.values(Chart.instances).filter(c=>!c.canvas.id.startsWith('arrival-')&&c.canvas.id!=='quadratic-chart').length===3");
});
for(const width of [320,768,1440]){
  test(`HW9 interarrival UI: independent controls, moments, density and ECDF fit ${width}px`,async()=>{
    await browser.viewport(width);
    for(const values of [defaults,{sampleSize:1,binCount:1},{sampleSize:2000,binCount:200}]){
      await generate(values);await coherent();
      // Native canvas overflow:clip is intrinsic to the replaced element, not page clipping.
      const a=await browser.evaluate(`(()=>{const w=document.documentElement.clientWidth;return{
        overflow:document.documentElement.scrollWidth>w,elements:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&
          (r.left < -1||r.right>w+1||e.scrollWidth>e.clientWidth+1);}).map(e=>e.tagName+'#'+e.id),
        hidden:[...document.querySelectorAll('html,body,main,section,.interarrival-chart')].some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX))};})()`);
      assert.deepEqual(a,{overflow:false,elements:[],hidden:false});
    }
    await browser.click('interarrival-reset');
    if(process.env.HW9_INTERARRIVAL_SCREENSHOT_DIR){
      const directory=process.env.HW9_INTERARRIVAL_SCREENSHOT_DIR;await mkdir(directory,{recursive:true});
      for(const [name,id]of [['controls','interarrival-form'],['density','interarrival-density-chart'],['cdf','interarrival-distance']]){
        await browser.evaluate(`document.getElementById('${id}').scrollIntoView();void 0`);const shot=await browser.send('Page.captureScreenshot',{format:'png'});
        await writeFile(path.join(directory,`${name}-${width}.png`),Buffer.from(shot.data,'base64'));
      }
    }
  });
}
