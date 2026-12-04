import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { startBrowser } from './browser-helper.mjs';
let browser,origin;
before(async()=>{browser=await startBrowser();await browser.navigate();origin=await browser.evaluate('location.origin');await openPage();});
after(async()=>{if(browser){await browser.close();assert.deepEqual(browser.exceptions,[],'No unhandled JavaScript exceptions');}});
async function openPage(){await browser.send('Page.navigate',{url:origin+'/homework-10/'});await browser.waitFor("location.pathname==='/homework-10/'&&document.readyState==='complete'");}
const near=(a,b,tol=6e-8)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<=tol*Math.max(1,Math.abs(b)),`${a} != ${b}`);
const text=id=>browser.evaluate(`document.getElementById(${JSON.stringify(id)}).textContent`);
const press=id=>browser.evaluate(`document.getElementById(${JSON.stringify(id)}).click();void 0`);
const snapshot=()=>browser.evaluate(`({result:PoissonQuadratic.lastScientificComparisons,rows:['count','wait','arrival','regression'].map(id=>[...document.querySelectorAll('#scientific-'+id+'-body tr')].map(r=>[...r.cells].map(c=>c.textContent))),active:document.getElementById('scientific-active').textContent,observation:document.getElementById('scientific-run-interpretation')?.textContent||null})`);
const others=()=>browser.evaluate(`({p:PoissonQuadratic.lastResult,w:PoissonQuadratic.lastInterarrivalResult,t:PoissonQuadratic.lastArrivalResult,q:PoissonQuadratic.lastQuadraticResult,
 charts:typeof Chart==='undefined'?null:Object.values(Chart.instances).map(c=>({id:c.id,canvas:c.canvas.id}))})`);
async function run(){await press('scientific-run');await browser.waitFor("!document.getElementById('scientific-run').disabled&&document.getElementById('scientific-feedback').textContent.includes('completed successfully')");}
async function coherent(){
  const s=await snapshot(),r=s.result;assert.equal(r.complete,true);assert.deepEqual(s.rows.map(rows=>rows.length),[4,4,4,6]);
  r.counts.forEach((v,i)=>{const a=v.summary;[v.rate,a.theoreticalMean,a.theoreticalVariance,a.empiricalMean,a.empiricalVariance,a.meanDifference,a.varianceDifference].forEach((value,j)=>near(Number(s.rows[0][i][j]),value));});
  r.interarrivals.forEach((v,i)=>{const a=v.summary;[v.rate,v.sampleSize,a.mean,a.theoreticalMean,a.variance,a.theoreticalVariance,v.distance.D].forEach((value,j)=>near(Number(s.rows[1][i][j]),value));assert.equal(v.censored,false);assert.equal(v.sample.length,v.sampleSize);});
  r.arrivals.forEach((v,i)=>{const a=v.summary;[v.arrivalIndex,a.theoreticalMean,a.mean,a.theoreticalVariance,a.variance,v.distance.D,a.coefficientOfVariation].forEach((value,j)=>near(Number(s.rows[2][i][j]),value));assert.equal(v.censored,false);assert.equal(v.diagnostics.generatedGaps,5000*v.arrivalIndex);});
  r.regressions.forEach((v,i)=>{const c=v.comparison,row=s.rows[3][i];assert.ok(row[0].startsWith(v.id+' — '));[c.pearson.r,c.linear.rSquared,c.quadratic.rSquared,c.deltaRSquared,c.fittedPearson.rSquared].forEach((value,j)=>value===null?assert.equal(row[j+1],'Undefined'):near(Number(row[j+1]),value));
    const expected=`Linear: ${c.identities.linear.status}; Fitted response: ${c.identities.fitted.status}; Nested models: ${c.identities.nested.status}; Equality/improvement: ${c.identities.equality.status}`;assert.equal(row[6],expected);
  });
  assert.ok(s.rows.flat(2).every(value=>!(/NaN|Infinity/.test(value))));assert.match(s.active,/Completed fixed-seed/);assert.match(s.observation,/not a monotonic convergence guarantee/);
  assert.equal(await browser.evaluate("document.querySelectorAll('canvas').length"),6);return s;
}
test('HW9 scientific initial UI: no heavy automatic run, no invented rows, complete conclusions and unchanged chart count',async()=>{
  const s=await snapshot();assert.equal(s.result,null);assert.deepEqual(s.rows,[[],[],[],[]]);assert.equal(s.observation,null);
  const controls=await browser.evaluate("[document.getElementById('scientific-run').disabled,document.getElementById('scientific-cancel').disabled,document.getElementById('scientific-reset').disabled]");assert.deepEqual(controls,[false,true,false]);
  assert.match(await text('scientific-feedback'),/only on request/);
  for(const id of ['conclusions-poisson','conclusions-regression','conclusions-limitations'])assert.ok((await text(id)).length>200);
  assert.equal(await browser.evaluate('Object.keys(Chart.instances).length'),6);
});
test('HW9 scientific cancellation before first completion: UI stays responsive and no partial tables or samples are committed',async()=>{
  const before=await others();await browser.evaluate('window.scientificTicks=0;window.scientificTimer=setInterval(()=>scientificTicks++,20);void 0');
  await press('scientific-run');await browser.waitFor("document.getElementById('scientific-feedback').textContent.includes('k=2')");
  assert.deepEqual((await snapshot()).rows,[[],[],[],[]]);assert.equal((await snapshot()).result,null);assert.ok(await browser.evaluate('scientificTicks>0'));
  await press('scientific-cancel');await browser.evaluate('clearInterval(scientificTimer);delete window.scientificTimer;delete window.scientificTicks;new Promise(r=>setTimeout(r,80))');
  assert.equal((await snapshot()).result,null);assert.deepEqual(await others(),before);assert.match(await text('scientific-feedback'),/cancelled/);
  assert.equal(await browser.evaluate("document.getElementById('scientific-run').disabled"),false);
});
test('HW9 scientific full run: all actual values, independent fixed references, identity states and no interactive/chart mutations',async()=>{
  const before=await others();await run();const s=await coherent();assert.deepEqual(await others(),before);
  assert.deepEqual(s.result.counts.map(r=>r.summary.theoreticalMean),[5,10,20,40]);assert.deepEqual(s.result.counts.map(r=>r.summary.empiricalMean),[4.86,9.886,19.826,39.529]);
  near(s.result.interarrivals[0].summary.mean,1.0419231214717333);near(s.result.interarrivals[3].summary.variance,.24112703378059794);
  near(s.result.arrivals[2].summary.mean,2.5207876336337023);near(s.result.arrivals[3].summary.coefficientOfVariation,1/Math.sqrt(10));
  assert.deepEqual(s.rows[3][0].slice(1,6),['0','0','1','1','1']);assert.deepEqual(s.rows[3][4].slice(1,6),Array(5).fill('Undefined'));
  assert.equal(s.rows[3][5][5],'Undefined');assert.match(s.rows[3][5][6],/Fitted response: Undefined/);
});
test('HW9 scientific cancellation after a completed run preserves every prior row and full sample',async()=>{
  const before=await snapshot(),active=await others();await press('scientific-run');await browser.waitFor("document.getElementById('scientific-feedback').textContent.includes('k=5')");
  assert.deepEqual(await snapshot(),before);await press('scientific-cancel');await browser.evaluate('new Promise(r=>setTimeout(r,80))');
  assert.deepEqual(await snapshot(),before);assert.deepEqual(await others(),active);assert.match(await text('scientific-feedback'),/previous completed run/);
});
test('HW9 scientific reset during pending work clears only comparisons and prevents delayed publication',async()=>{
  const active=await others();await press('scientific-run');await browser.waitFor("document.getElementById('scientific-run').disabled");await press('scientific-reset');
  await browser.evaluate('new Promise(r=>setTimeout(r,100))');const empty=await snapshot();assert.equal(empty.result,null);assert.deepEqual(empty.rows,[[],[],[],[]]);assert.equal(empty.observation,null);assert.deepEqual(await others(),active);
  await run();await coherent();assert.deepEqual(await others(),active);
});
test('HW9 scientific UI error: scheduler failure preserves the previous completed comparison without partial rows',async()=>{
  const before=await snapshot(),active=await others();
  await browser.evaluate("(()=>{const original=setTimeout;window.setTimeout=()=>{throw Error('Controlled comparative scheduler failure');};try{document.getElementById('scientific-run').click();}finally{window.setTimeout=original;}})();void 0");
  await browser.waitFor("!document.getElementById('scientific-run').disabled");assert.match(await text('scientific-feedback'),/Controlled comparative scheduler failure/);
  assert.deepEqual(await snapshot(),before);assert.deepEqual(await others(),active);
});
test('HW9 scientific repeatability and isolation: reruns are identical and all four interactive resets/edits preserve fixed comparisons',async()=>{
  const before=await snapshot();await run();assert.deepEqual(await snapshot(),before);
  for(const id of ['poisson-reset','interarrival-reset','arrival-reset','quadratic-reset']){await press(id);await browser.waitFor(`!document.getElementById('${id}').disabled`);assert.deepEqual(await snapshot(),before);}
  await browser.set('quadratic-example','noisy');await press('quadratic-load-example');assert.deepEqual(await snapshot(),before);
  await browser.set('quadratic-input','0,0\n1,NaN\n2,4');await press('quadratic-apply');assert.deepEqual(await snapshot(),before);
  const current=await others();await run();assert.deepEqual(await others(),current);assert.deepEqual(await snapshot(),before);
});
test('HW9 scientific CDN fallback: all comparisons and conclusions work without Chart.js, and normal reload restores original chart count',async()=>{
  await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*cdn.jsdelivr.net*']});await openPage();
  assert.equal(await browser.evaluate('typeof Chart'),'undefined');assert.equal((await snapshot()).result,null);const active=await others();await run();await coherent();assert.deepEqual(await others(),active);
  assert.match(await text('conclusion-equality'),/c=0/);assert.match(await text('conclusion-degenerate'),/Undefined/);
  await press('scientific-reset');assert.deepEqual((await snapshot()).rows,[[],[],[],[]]);
  await browser.send('Network.setBlockedURLs',{urls:[]});await openPage();await browser.waitFor("typeof Chart==='function'&&Object.keys(Chart.instances).length===6");await run();await coherent();
});
for(const width of [320,768,1440])test(`HW9 scientific responsive: four populated tables and completed conclusions fit ${width}px without clipping`,async()=>{
  await browser.viewport(width);await coherent();
  const layout=await browser.evaluate(`(()=>{const w=document.documentElement.clientWidth;return{
    overflow:document.documentElement.scrollWidth>w,elements:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.left < -1||r.right>w+1||e.scrollWidth>e.clientWidth+1);}).map(e=>e.tagName+'#'+e.id),
    hidden:[...document.querySelectorAll('html,body,main,section,table,.formula')].some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX)),
    tableCount:document.querySelectorAll('.scientific-table').length};})()`);
  assert.deepEqual(layout,{overflow:false,elements:[],hidden:false,tableCount:4});
  if(process.env.HW9_SCIENTIFIC_SCREENSHOT_DIR){const directory=process.env.HW9_SCIENTIFIC_SCREENSHOT_DIR;await mkdir(directory,{recursive:true});
    for(const id of ['scientific-count-table','scientific-wait-table','scientific-arrival-table','scientific-regression-table','conclusions-limitations']){
      await browser.evaluate(`document.getElementById('${id}').scrollIntoView();void 0`);const shot=await browser.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(directory,`${id}-${width}.png`),Buffer.from(shot.data,'base64'));
    }
  }
});
