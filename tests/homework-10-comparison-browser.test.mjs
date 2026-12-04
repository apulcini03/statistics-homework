import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startBrowser } from './browser-helper.mjs';
let browser,origin;
before(async()=>{browser=await startBrowser();await browser.navigate();origin=await browser.evaluate('location.origin');await openPage();});
after(async()=>{if(browser){await browser.close();assert.deepEqual(browser.exceptions,[],'No unhandled JavaScript exceptions');}});
async function openPage(){await browser.send('Page.navigate',{url:origin+'/homework-10/'});await browser.waitFor("location.pathname==='/homework-10/'&&document.readyState==='complete'");}
const near=(a,b,tol=2e-10)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const text=id=>browser.evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);
const apply=async raw=>{await browser.set('quadratic-input',raw);await browser.click('quadratic-apply');};
const load=async id=>{await browser.set('quadratic-example',id);await browser.click('quadratic-load-example');};
const snapshot=()=>browser.evaluate(`(()=>{const r=PoissonQuadratic.lastQuadraticResult,c=typeof Chart==='undefined'?null:Chart.getChart('quadratic-chart');return{
  result:r,table:[...document.querySelectorAll('#comparison-body tr')].map(r=>[...r.cells].map(c=>c.textContent)),
  text:document.getElementById('regression-comparison').textContent,
  chart:c?{id:c.id,sets:c.data.datasets.map(d=>({label:d.label,data:d.data,tension:d.tension})),
    finite:c.data.datasets.every((_,i)=>c.getDatasetMeta(i).data.every(p=>p.skip||Number.isFinite(p.x)&&Number.isFinite(p.y)))}:null};})()`);
const others=()=>browser.evaluate(`({p:PoissonQuadratic.lastResult,w:PoissonQuadratic.lastInterarrivalResult,t:PoissonQuadratic.lastArrivalResult,
 charts:typeof Chart==='undefined'?null:['poisson-count-chart','interarrival-density-chart','interarrival-cdf-chart','arrival-density-chart','arrival-cdf-chart'].map(id=>Chart.getChart(id).id)})`);
async function coherent(){
  const s=await snapshot(),r=s.result.comparison,l=r.linear,q=r.quadratic;assert.deepEqual(q,s.result.model);assert.equal(l.n,s.result.dataset.length);
  assert.deepEqual(s.table.map(r=>r[0]),['Model status','Model equation','SSE','SST','SSR','R²','Number of parameters']);
  assert.deepEqual(s.table[0],['Model status',l.status,q.status]);assert.deepEqual(s.table.at(-1),['Number of parameters','2','3']);
  for(const [index,key]of [[2,'SSE'],[3,'SST'],[4,'SSR'],[5,'rSquared']]){
    for(const [column,m]of [[1,l],[2,q]]){if(m.status!=='Valid')assert.equal(s.table[index][column],m.status);else if(m[key]===null)assert.equal(s.table[index][column],'Undefined');else near(Number(s.table[index][column]),m[key]);}
  }
  if(l.status==='Valid'){
    const equation=s.table[1][1].match(/^Ŷ = (\S+) ([+−]) (\S+) X$/);assert.ok(equation);near(Number(equation[1]),l.alpha);near(Number(equation[3])*(equation[2]==='−'?-1:1),l.beta);
  }
  assert.equal(s.table[1][2],await text('quadratic-equation'));
  for(const [id,result,key]of [['comparison-pearson',r.pearson,'r'],['comparison-pearson-squared',r.pearson,'rSquared'],['comparison-fitted',r.fittedPearson,'r'],['comparison-fitted-squared',r.fittedPearson,'rSquared']]){
    if(result.status==='Valid')near(Number(await text(id)),result[key]);else assert.equal(await text(id),result.status);
  }
  if(r.deltaRSquared!==null)near(Number(await text('comparison-delta')),r.deltaRSquared);
  for(const key of ['linear','fitted','nested','equality']){const c=r.identities[key],label=await text('comparison-'+key+'-check');assert.ok(label.includes(c.status));if(c.left!==null&&c.left!==undefined)assert.ok(label.includes(Number(c.left.toPrecision(12)).toString()));}
  assert.doesNotMatch(s.text,/NaN|Infinity/);
  if(s.chart){assert.equal(s.chart.finite,true);assert.deepEqual(s.chart.sets[0].data,s.result.dataset);assert.deepEqual(s.chart.sets[1].data,s.result.curve);
    assert.deepEqual(s.chart.sets[2].data,r.linearCurve);assert.equal(s.chart.sets[2].label,'Linear OLS fit');assert.equal(s.chart.sets[1].tension,0);assert.equal(s.chart.sets[2].tension,0);
  }
  return s;
}
test('HW9 comparison UI A: actual values, common active data, zero raw correlation and unit quadratic R²',async()=>{
  await browser.waitFor("typeof Chart==='function'&&Object.keys(Chart.instances).length===6");const s=await coherent(),r=s.result.comparison;
  assert.equal(r.linear.alpha,2);assert.equal(r.linear.beta,0);assert.equal(r.pearson.r,0);assert.equal(r.linear.rSquared,0);assert.equal(r.quadratic.rSquared,1);assert.equal(r.deltaRSquared,1);
  assert.equal(s.chart.sets.length,3);assert.equal(await browser.evaluate("document.querySelectorAll('textarea').length"),1);
});
test('HW9 comparison UI B: both signs of perfect linear association produce geometrically coincident line and parabola',async()=>{
  for(const id of ['linearPositive','linearNegative']){
    await load(id);const s=await coherent(),r=s.result.comparison;near(r.pearson.r,id==='linearPositive'?1:-1);near(r.deltaRSquared,0);assert.equal(r.identities.equality.equivalent,true);
    const geometry=await browser.evaluate(`(()=>{const r=PoissonQuadratic.lastQuadraticResult,c=Chart.getChart('quadratic-chart');return r.curve.every(p=>Math.abs(c.scales.y.getPixelForValue(p.y)-c.scales.y.getPixelForValue(PoissonQuadratic.predictLinear(r.comparison.linear,p.x)))<1e-8);})()`);
    assert.equal(geometry,true);assert.match(await text('comparison-equality-check'),/Equivalent/);
  }
});
test('HW9 comparison UI C: noisy example shows the independent rational linear and quadratic metrics',async()=>{
  await load('noisy');const r=(await coherent()).result.comparison;
  near(r.linear.alpha,11/5);near(r.linear.beta,-1/5);near(r.linear.SSE,72/5);near(r.linear.rSquared,1/37);
  near(r.quadratic.SSE,144/35);near(r.quadratic.rSquared,187/259);near(r.pearson.r,-1/Math.sqrt(37));near(r.deltaRSquared,180/259);
  assert.match(await text('comparison-interpretation'),/resolved improvement/);
});
test('HW9 comparison UI D/E: constant response and constant fitted predictions have different Undefined quantities',async()=>{
  await load('constantResponse');let r=(await coherent()).result.comparison;assert.equal(r.linear.rSquared,null);assert.equal(r.quadratic.rSquared,null);assert.equal(await text('comparison-pearson'),'Undefined');
  await load('constantFit');r=(await coherent()).result.comparison;assert.equal(r.pearson.r,0);assert.equal(r.linear.rSquared,0);near(r.quadratic.rSquared,0);
  assert.equal(await text('comparison-fitted-squared'),'Undefined');assert.equal(r.identities.fitted.status,'Undefined');assert.doesNotMatch(await text('comparison-fitted-check'),/Verified/);
  assert.equal(r.identities.equality.equivalent,true);assert.match(await text('comparison-fitted-check'),/rounding resolution/);
});
test('HW9 comparison UI: Apply, unapplied edits, invalid input and Reset never leave stale or mixed-model results',async()=>{
  await load('noisy');let previous=await snapshot();const other=await others();
  await browser.set('quadratic-input','0,0\n1,1');assert.deepEqual(await snapshot(),previous);await browser.click('quadratic-apply');assert.deepEqual(await snapshot(),previous);
  for(const raw of ['0,0\n1,1\n2,NaN','0,0\n0,1\n1,2','1,0\n1,1\n1,2']){await apply(raw);assert.deepEqual(await snapshot(),previous);assert.deepEqual(await others(),other);}
  for(const raw of ['-2,-3\n-1,-1\n0,1\n1,3\n2,5','-1,5\n0,5\n1,5','-2,4\n-1,1\n0,0\n1,1\n2,4']){await apply(raw);const next=await coherent();assert.notDeepEqual(next.result.comparison,previous.result.comparison);previous=next;assert.deepEqual(await others(),other);}
  await browser.click('quadratic-reset');assert.equal((await coherent()).result.comparison.deltaRSquared,1);assert.deepEqual(await others(),other);
});
test('HW9 comparison graph: residual switch retains both models and shows only actual quadratic vertical residuals',async()=>{
  await load('noisy');const before=(await coherent()).result;await browser.click('quadratic-residuals');const s=await coherent();
  assert.deepEqual(s.result,before);assert.equal(s.chart.sets.length,4);assert.match(s.chart.sets[3].label,/Quadratic/);
  assert.match(await text('quadratic-residual-control'),/quadratic/);assert.match(await text('quadratic-chart-note'),/only to the quadratic model/);
  const geometry=await browser.evaluate(`(()=>{const r=PoissonQuadratic.lastQuadraticResult,c=Chart.getChart('quadratic-chart'),d=c.data.datasets[3].data,m=c.getDatasetMeta(3);return r.dataset.every((p,i)=>d[3*i].x===d[3*i+1].x&&d[3*i+1].y===r.model.predictions[i]&&m.data[3*i].x===m.data[3*i+1].x&&m.data[3*i+2].skip);})()`);
  assert.equal(geometry,true);await browser.click('quadratic-residuals');assert.equal((await coherent()).chart.sets.length,3);
});
test('HW9 comparison UI: tiny X, near-identical models and maximum dataset remain coherent',async()=>{
  const x=[-2,-1,0,1,2];await apply(x.map(x=>`${x*1e-150},${x*x}`).join('\n'));near((await coherent()).result.comparison.deltaRSquared,1);
  await apply(x.map(x=>`${x},${2*x+1+1e-8*x*x}`).join('\n'));const r=(await coherent()).result.comparison;
  assert.equal(r.identities.equality.status,'Unavailable');assert.match(await text('comparison-equality-check'),/Unavailable/);
  await apply(Array.from({length:5000},(_,i)=>`${x[i%5]},${x[i%5]**2}`).join('\n'));const s=await coherent();assert.equal(s.result.comparison.linear.predictions.length,5000);near(s.result.comparison.linear.SSE,14000);near(s.result.comparison.deltaRSquared,1);
  await browser.click('quadratic-reset');
});
test('HW9 comparison state: all three Poisson resets preserve the comparison and it never changes their data or charts',async()=>{
  await load('noisy');const before=await snapshot();for(const id of ['poisson-reset','interarrival-reset','arrival-reset']){await browser.click(id);assert.deepEqual(await snapshot(),before);}
  const other=await others();for(const id of ['constantFit','linearNegative','exact']){await load(id);await coherent();assert.deepEqual(await others(),other);}
  assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),6);
});
test('HW9 comparison CDN fallback: all metrics and identities work without charts and recover on reload',async()=>{
  await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*cdn.jsdelivr.net*']});await openPage();
  assert.equal(await browser.evaluate('typeof Chart'),'undefined');assert.equal((await coherent()).chart,null);
  for(const id of ['noisy','linearNegative','constantFit']){await load(id);assert.equal((await coherent()).chart,null);}
  await browser.click('quadratic-residuals');await browser.click('quadratic-reset');assert.equal((await coherent()).result.comparison.deltaRSquared,1);
  assert.match(await text('quadratic-chart-warning'),/Chart.js is unavailable/);
  await browser.send('Network.setBlockedURLs',{urls:[]});await openPage();await browser.waitFor("typeof Chart==='function'&&Object.keys(Chart.instances).length===6");await coherent();
});
for(const width of [320,768,1440])test(`HW9 comparison responsive: table, identities, precision notes and single chart fit ${width}px`,async()=>{
  await browser.viewport(width);
  for(const id of ['exact','noisy','linearNegative','constantResponse','constantFit']){
    await load(id);await coherent();await browser.evaluate("document.getElementById('comparison-numerics').open=true;void 0");
    const layout=await browser.evaluate(`(()=>{const w=document.documentElement.clientWidth;return{
      overflow:document.documentElement.scrollWidth>w,elements:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.left < -1||r.right>w+1||e.scrollWidth>e.clientWidth+1);}).map(e=>e.tagName+'#'+e.id),
      clipped:[...document.querySelectorAll('html,body,main,section,table,.interarrival-chart')].some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX))};})()`);
    assert.deepEqual(layout,{overflow:false,elements:[],clipped:false});
  }
  await load('noisy');if(process.env.HW9_COMPARISON_SCREENSHOT_DIR){
    const directory=process.env.HW9_COMPARISON_SCREENSHOT_DIR;await mkdir(directory,{recursive:true});
    for(const id of ['comparison-table','comparison-statistics','comparison-checks','quadratic-chart']){
      await browser.evaluate(`document.getElementById('${id}').scrollIntoView();void 0`);const shot=await browser.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(directory,`${id}-${width}.png`),Buffer.from(shot.data,'base64'));
    }
  }
  await browser.click('quadratic-reset');
});
