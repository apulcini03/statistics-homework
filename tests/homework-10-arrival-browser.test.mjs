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
const set=async values=>{for(const [key,value]of Object.entries(values))await browser.set('arrival-'+key,value);};
const generate=async values=>{await set(values);await browser.click('arrival-generate');};
const defaults={rate:2,arrivalIndex:5,sampleSize:5000,seed:42,binCount:30};
const near=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=1e-10*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const data=()=>browser.evaluate('JSON.stringify(PoissonQuadratic.lastArrivalResult)');
const others=()=>browser.evaluate(`({p:JSON.stringify(PoissonQuadratic.lastResult),w:JSON.stringify(PoissonQuadratic.lastInterarrivalResult),
  panels:['poisson-statistics','interarrival-statistics','interarrival-distance'].map(id=>document.getElementById(id).textContent),
  charts:typeof Chart==='undefined'?null:['poisson-count-chart','interarrival-density-chart','interarrival-cdf-chart'].map(id=>Chart.getChart(id)?.id)})`);
const snapshot=()=>browser.evaluate(`(()=>{const r=PoissonQuadratic.lastArrivalResult;return{
  parameters:{rate:r.rate,arrivalIndex:r.arrivalIndex,sampleSize:r.sampleSize,seed:r.seed,binCount:r.binCount},summary:r.summary,distance:r.distance,
  first:r.sample.slice(0,5),diagnostics:r.diagnostics,area:r.histogram.area,range:r.histogram.upper,tail:r.theoreticalTail,mode:r.mode,censored:r.censored,jumps:r.ecdf.points.length,
  charts:typeof Chart==='undefined'?null:['arrival-density-chart','arrival-cdf-chart'].map(id=>{const c=Chart.getChart(id);return c?{id:c.id,
    title:c.options.plugins.title.text,labels:c.data.datasets.map(d=>d.label),lengths:c.data.datasets.map(d=>d.data.length),xMax:c.options.scales.x.max,
    titles:[c.options.scales.x.title.text,c.options.scales.y.title.text],stepped:c.data.datasets[0].stepped||false,
    finite:c.data.datasets.every((_,n)=>c.getDatasetMeta(n).data.every(p=>p.skip||Number.isFinite(p.x)&&Number.isFinite(p.y)))}:null;})};})()`);
async function coherent(){
  const a=await snapshot(),s=a.summary;assert.equal(a.mode,'fixed-arrival');assert.equal(a.censored,false);assert.equal(s.size,a.parameters.sampleSize);
  assert.equal(a.diagnostics.generatedGaps,s.size*a.parameters.arrivalIndex);assert.equal(a.diagnostics.completedReplicas,s.size);near(a.area,1);assert.equal(a.range,s.maximum);
  for(const key of ['size','mean','variance','standardDeviation','minimum','maximum','theoreticalMean','theoreticalVariance','theoreticalStandardDeviation','coefficientOfVariation','relativeMeanError','relativeVarianceError']){
    const output=await text('arrival-stat-'+key);if(s[key]===null)assert.equal(output,'Undefined');else near(Number(output),s[key]);
  }
  for(const key of ['D','dPlus','dMinus'])near(Number(await text('arrival-stat-'+key)),a.distance[key]);
  assert.doesNotMatch(await text('arrival-statistics'),/NaN|Infinity/);assert.match(await text('arrival-interpretation'),/not a p-value/);
  if(a.charts&&a.charts.every(Boolean)){
    assert.deepEqual(a.charts[0].titles,['Time of the k-th arrival','Density']);assert.deepEqual(a.charts[1].titles,['Time of the k-th arrival','Cumulative probability']);
    assert.deepEqual(a.charts[0].lengths,[a.parameters.binCount,501]);assert.deepEqual(a.charts[1].lengths,[a.jumps+1,501]);assert.equal(a.charts[1].stepped,'before');
    for(const c of a.charts){assert.equal(c.finite,true);assert.equal(c.xMax,a.range);assert.match(c.title,new RegExp('k = '+a.parameters.arrivalIndex));assert.match(c.title,new RegExp('λ = '+a.parameters.rate));}
    assert.equal(await browser.evaluate(`(()=>{const r=PoissonQuadratic.lastArrivalResult,h=Chart.getChart('arrival-density-chart'),c=Chart.getChart('arrival-cdf-chart');return h.data.datasets[0].data.every((p,i)=>p.x===r.histogram.bins[i].lower+r.histogram.bins[i].width/2&&p.y===r.histogram.bins[i].density)&&
      h.data.datasets[1].data.every(p=>p.y===PoissonQuadratic.erlangPDF(r.arrivalIndex,r.rate,p.x))&&
      c.data.datasets[1].data.every(p=>p.y===PoissonQuadratic.erlangCDF(r.arrivalIndex,r.rate,p.x))&&
      c.data.datasets[0].data.slice(1).every((p,i)=>p.x===r.ecdf.points[i].x&&p.y===r.ecdf.points[i].right);})()`),true);
  }
  return a;
}
test('HW9 arrival UI: initial fixed-order sample, real summary and five distinct chart instances',async()=>{
  await browser.waitFor("typeof Chart==='function'&&Object.values(Chart.instances).filter(c=>c.canvas.id!=='quadratic-chart').length===5");
  const a=await coherent();assert.deepEqual(a.parameters,defaults);near(a.summary.mean,2.5207876336337023);near(a.summary.variance,1.2475584357704685);
  assert.equal(a.summary.theoreticalMean,2.5);assert.equal(a.summary.theoreticalVariance,1.25);near(a.distance.D,.014800634054484951);
  assert.equal(a.diagnostics.generatedGaps,25000);assert.equal(a.first[0],a.diagnostics.firstPath.arrivalTime);assert.match(await text('arrival-active'),/One T_k per trajectory/);
});
test('HW9 arrival graph geometry: histogram edges match bins and ECDF uses only right-continuous steps',async()=>{
  const value=await browser.evaluate(`(()=>{const r=PoissonQuadratic.lastArrivalResult,h=Chart.getChart('arrival-density-chart'),c=Chart.getChart('arrival-cdf-chart');
    const bars=h.getDatasetMeta(0).data.every((b,i)=>Math.abs(b.x-b.width/2-h.scales.x.getPixelForValue(r.histogram.bins[i].lower))<1e-6&&
      Math.abs(b.x+b.width/2-h.scales.x.getPixelForValue(r.histogram.bins[i].upper))<1e-6);
    const m=c.getDatasetMeta(0),ops=[];m.dataset.path({moveTo:(x,y)=>ops.push({x,y}),lineTo:(x,y)=>ops.push({x,y}),closePath:()=>{}});
    let jumps=0;for(let i=1;i<ops.length;i++){const a=ops[i-1],b=ops[i];if(a.x!==b.x&&a.y!==b.y)return false;if(a.y!==b.y){jumps++;if(Math.abs(b.x-m.data[jumps].x)>1e-8)return false;}}
    return bars&&jumps===r.ecdf.points.length;})()`);assert.equal(value,true);
});
test('HW9 arrival controls: repeated generation, rate scaling, seed changes and reset are deterministic',async()=>{
  const original=await data(),o=await others();await generate(defaults);assert.equal(await data(),original);const base=await snapshot();
  await generate({rate:4});const scaled=await coherent();near(scaled.summary.mean,base.summary.mean/2);near(scaled.summary.variance,base.summary.variance/4);
  await generate({rate:2,seed:17,sampleSize:1000,binCount:12});assert.notDeepEqual((await coherent()).first,base.first);
  await browser.click('arrival-reset');assert.equal(await data(),original);assert.deepEqual(await others(),o);assert.equal(await browser.evaluate("Object.values(Chart.instances).filter(c=>c.canvas.id!=='quadratic-chart').length"),5);
});
test('HW9 k comparison: k=1 exponential equivalence, linear moments and decreasing relative variability',async()=>{
  for(const k of [1,2,5,30]){
    await generate({arrivalIndex:k,sampleSize:1000});const a=await coherent();near(a.summary.theoreticalMean,k/2);near(a.summary.theoreticalVariance,k/4);
    near(a.summary.theoreticalStandardDeviation,Math.sqrt(k)/2);near(a.summary.coefficientOfVariation,1/Math.sqrt(k));
    const origin=await browser.evaluate('PoissonQuadratic.lastArrivalResult.theory[0].pdf');assert.equal(origin,k===1?2:0);
    if(k===1){assert.match(await text('arrival-interpretation'),/exactly the exponential/);
      assert.equal(await browser.evaluate('PoissonQuadratic.lastArrivalResult.theory.every(p=>p.pdf===PoissonQuadratic.exponentialPDF(2,p.x)&&p.cdf===PoissonQuadratic.exponentialCDF(2,p.x))'),true);}
    else assert.match(await text('arrival-interpretation'),/Increasing absolute variance/);
  }
  await browser.click('arrival-reset');
});
test('HW9 arrival validation: edits are inert and invalid controls preserve complete data, charts and earlier experiments',async()=>{
  const a=await snapshot(),sample=await data(),o=await others();await set({seed:17});assert.deepEqual(await snapshot(),a);
  for(const values of [{rate:0},{rate:-1},{rate:'1e309'},{rate:2,arrivalIndex:0},{arrivalIndex:-1},{arrivalIndex:1.5},{arrivalIndex:31},
    {arrivalIndex:5,sampleSize:0},{sampleSize:5001},{sampleSize:1.5},{sampleSize:5000,seed:-1},{seed:2**32},{seed:1.5},{seed:''},
    {seed:42,binCount:0},{binCount:201},{binCount:1.5},{binCount:30,arrivalIndex:30,sampleSize:5000}]){
    await generate(values);assert.deepEqual(await snapshot(),a);assert.equal(await data(),sample);assert.deepEqual(await others(),o);
    assert.match(await text('arrival-feedback'),/previous valid arrival sample is unchanged/);
  }
  await browser.click('arrival-reset');
});
test('HW9 arrival singletons, extreme permitted rates and maximum workload retain all observations',async()=>{
  for(const params of [{rate:2,arrivalIndex:5,sampleSize:1,seed:42,binCount:1},{rate:1e-6,arrivalIndex:5,sampleSize:1000,binCount:30},
    {rate:1e6,arrivalIndex:30,sampleSize:3333,binCount:200}]){
    await generate(params);const a=await coherent();assert.equal(a.summary.size,params.sampleSize);assert.equal(a.diagnostics.generatedGaps,params.sampleSize*params.arrivalIndex);
    if(params.sampleSize===1){assert.equal(a.summary.variance,null);assert.equal(a.summary.standardDeviation,null);assert.match(await text('arrival-interpretation'),/M = 1/);}
    assert.ok(a.first.every(t=>t>0));assert.equal(await browser.evaluate("Object.values(Chart.instances).filter(c=>c.canvas.id!=='quadratic-chart').length"),5);
  }
  await browser.click('arrival-reset');
});
test('HW9 triple isolation: changing or resetting any one experiment preserves the other two',async()=>{
  const a=await data(),charts=(await snapshot()).charts;
  await browser.set('poisson-seed',17);await browser.click('poisson-run');assert.equal(await data(),a);assert.deepEqual((await snapshot()).charts,charts);
  await browser.set('interarrival-seed',17);await browser.click('interarrival-generate');assert.equal(await data(),a);assert.deepEqual((await snapshot()).charts,charts);
  const old=await others();await generate({seed:17});assert.deepEqual(await others(),old);await browser.click('arrival-reset');assert.deepEqual(await others(),old);
  const current=await data();await browser.click('poisson-reset');await browser.click('interarrival-reset');assert.equal(await data(),current);
});
test('HW9 arrival cancellation and concurrent runs: no partial commits or cross-experiment reset',async()=>{
  const previous=await data(),o=await others(),charts=(await snapshot()).charts;
  await set({arrivalIndex:30,sampleSize:3333});await browser.evaluate(`(async()=>{document.getElementById('arrival-form').requestSubmit();await new Promise(r=>setTimeout(r,0));
    const e=document.getElementById('arrival-seed');e.value='17';e.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,30));})()`);
  assert.equal(await data(),previous);assert.deepEqual(await others(),o);assert.deepEqual((await snapshot()).charts,charts);
  await set({arrivalIndex:5,sampleSize:1000,seed:17});
  await browser.evaluate("document.getElementById('poisson-form').requestSubmit();document.getElementById('interarrival-form').requestSubmit();document.getElementById('arrival-form').requestSubmit();void 0");
  await browser.waitFor("['poisson-run','interarrival-generate','arrival-generate'].every(id=>!document.getElementById(id).disabled)");
  assert.equal((await coherent()).parameters.seed,17);assert.equal(await browser.evaluate("Object.values(Chart.instances).filter(c=>c.canvas.id!=='quadratic-chart').length"),5);
  await set({arrivalIndex:30,sampleSize:3333});await browser.evaluate("document.getElementById('arrival-form').requestSubmit();document.getElementById('arrival-reset').click();void 0");
  await browser.evaluate('new Promise(r=>setTimeout(r,30))');assert.deepEqual((await coherent()).parameters,defaults);
});
test('HW9 arrival chart failure: numeric results survive and cleanup does not destroy earlier chart instances',async()=>{
  const o=await others();await browser.evaluate("window.savedArrivalChart=Chart;window.Chart=class extends savedArrivalChart{constructor(...a){super(...a);throw Error('Controlled arrival chart failure');}};void 0");
  await browser.click('arrival-reset');const a=await coherent();assert.deepEqual(a.charts,[null,null]);assert.match(await text('arrival-density-warning'),/Controlled arrival/);
  assert.equal(await browser.evaluate("Object.values(Chart.instances).filter(c=>c.canvas.id!=='quadratic-chart').length"),3);assert.deepEqual(await others(),o);
  await browser.evaluate('window.Chart=window.savedArrivalChart;delete window.savedArrivalChart;void 0');await browser.click('arrival-reset');assert.equal(await browser.evaluate("Object.values(Chart.instances).filter(c=>c.canvas.id!=='quadratic-chart').length"),5);
});
test('HW9 arrival CDN fallback: all three numerical experiments stay usable and recover without duplicate charts',async()=>{
  await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*cdn.jsdelivr.net*']});await openPage();
  assert.equal(await browser.evaluate('typeof Chart'),'undefined');assert.equal((await coherent()).charts,null);
  await generate({arrivalIndex:1,sampleSize:1000,seed:17});await coherent();assert.match(await text('arrival-cdf-warning'),/Chart.js is unavailable/);
  const arrival=await data();await browser.set('poisson-seed',17);await browser.click('poisson-run');await browser.click('interarrival-reset');assert.equal(await data(),arrival);
  await browser.click('arrival-reset');near((await coherent()).summary.mean,2.5207876336337023);
  await browser.send('Network.setBlockedURLs',{urls:[]});await openPage();await browser.waitFor("typeof Chart==='function'&&Object.values(Chart.instances).filter(c=>c.canvas.id!=='quadratic-chart').length===5");
});
for(const width of [320,768,1440]){
  test(`HW9 arrival UI: all controls, moments, density and ECDF fit ${width}px`,async()=>{
    await browser.viewport(width);
    for(const values of [defaults,{arrivalIndex:1,sampleSize:1,binCount:1},{arrivalIndex:30,sampleSize:1000,binCount:200}]){
      await generate(values);await coherent();const a=await browser.evaluate(`(()=>{const w=document.documentElement.clientWidth;return{
        overflow:document.documentElement.scrollWidth>w,elements:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&
          (r.left < -1||r.right>w+1||e.scrollWidth>e.clientWidth+1);}).map(e=>e.tagName+'#'+e.id),
        hidden:[...document.querySelectorAll('html,body,main,section,.interarrival-chart')].some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX))};})()`);
      assert.deepEqual(a,{overflow:false,elements:[],hidden:false});
    }
    await browser.click('arrival-reset');
    if(process.env.HW9_ARRIVAL_SCREENSHOT_DIR){
      const directory=process.env.HW9_ARRIVAL_SCREENSHOT_DIR;await mkdir(directory,{recursive:true});
      for(const [name,id]of [['controls','arrival-form'],['density','arrival-density-chart'],['cdf','arrival-distance']]){
        await browser.evaluate(`document.getElementById('${id}').scrollIntoView();void 0`);const shot=await browser.send('Page.captureScreenshot',{format:'png'});
        await writeFile(path.join(directory,`${name}-${width}.png`),Buffer.from(shot.data,'base64'));
      }
    }
  });
}
