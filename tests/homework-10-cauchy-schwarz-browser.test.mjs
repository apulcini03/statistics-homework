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
const state=()=>browser.evaluate(`({p:PoissonQuadratic.lastResult,w:PoissonQuadratic.lastInterarrivalResult,t:PoissonQuadratic.lastArrivalResult,q:PoissonQuadratic.lastQuadraticResult,s:PoissonQuadratic.lastScientificComparisons,
  charts:typeof Chart==='undefined'?null:Object.values(Chart.instances).map(c=>({id:c.id,canvas:c.canvas.id}))})`);
async function pointer(selector){
  const position=await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2};})()`);
  for(const type of ['mousePressed','mouseReleased'])await browser.send('Input.dispatchMouseEvent',{type,button:'left',clickCount:1,...position});
}
const near=(a,b)=>assert.ok(Number.isFinite(a)&&Math.abs(a-b)<2e-12,`${a} != ${b}`);

test('HW9 Cauchy browser: separate English theory card is inserted between exercises without changing completed status or experiments',async()=>{
  const s=await browser.evaluate(`({heading:document.getElementById('cauchy-schwarz').textContent,lang:document.documentElement.lang,
    siblings:[...document.querySelector('main').children].filter(e=>e.tagName==='SECTION').map(e=>e.getAttribute('aria-labelledby')),
    stage:document.querySelector('header').textContent,proofSteps:document.querySelectorAll('#cs-proof > ol > li').length,
    newControls:document.querySelector('section[aria-labelledby="cauchy-schwarz"]').querySelectorAll('canvas,form,input,button,select,script').length,
    cardClass:document.getElementById('cauchy-schwarz').parentElement.className,canvases:document.querySelectorAll('canvas').length,charts:Object.keys(Chart.instances).length})`);
  assert.equal(s.heading,'Exercise 1.B — Cauchy–Schwarz Inequality');assert.equal(s.lang,'en');assert.deepEqual(s.siblings,['assignment','exercise-1','cauchy-schwarz','exercise-2','conclusions']);
  assert.match(s.stage,/Step 8 of 8 — Completed/);assert.equal(s.proofSteps,4);assert.equal(s.newControls,0);assert.equal(s.cardClass,'card');assert.equal(s.canvases,6);assert.equal(s.charts,6);
  const a=await state();near(a.w.summary.mean,.49823639127700176);near(a.t.summary.mean,2.5207876336337023);assert.equal(a.q.comparison.deltaRSquared,1);assert.equal(a.s,null);
});
test('HW9 Cauchy browser navigation: actual pointer follows new anchor and existing Pearson/OLS references without mutating state',async()=>{
  const before=await state();await pointer('nav a[href="#cauchy-schwarz"]');await browser.waitFor("location.hash==='#cauchy-schwarz'");
  assert.equal(await browser.evaluate("document.getElementById('cauchy-schwarz').closest('section').getAttribute('aria-labelledby')"),'cauchy-schwarz');
  await pointer('#cs-regression a[href="#pearson-relationship"]');await browser.waitFor("location.hash==='#pearson-relationship'");
  await pointer('nav a[href="#cauchy-schwarz"]');await pointer('#cs-regression a[href="#ols-decomposition-proof"]');await browser.waitFor("location.hash==='#ols-decomposition-proof'");
  assert.deepEqual(await state(),before);
});
test('HW9 Cauchy browser proof: real DOM retains zero case, expansion, normalization and readable optional Young/Holder argument',async()=>{
  assert.ok((await text('cs-zero-case')).includes('without any division'));assert.ok((await text('cs-expansion')).includes('− 2t(x·y)'));
  assert.ok((await text('cs-choice')).includes('(x·y)/‖y‖²'));assert.ok((await text('cs-pearson-bound')).includes('−1 ≤ r ≤ 1'));
  assert.ok((await text('cs-perfect-correlation')).includes('β>0'));assert.ok((await text('cs-perfect-correlation')).includes('β<0'));
  const before=await state();await pointer('#holder-extension > summary');
  assert.equal(await browser.evaluate("document.getElementById('holder-extension').open"),true);
  assert.ok((await text('holder-young-proof')).includes('b=0'));assert.ok((await text('holder-zero-case')).includes('either norm is zero'));
  assert.equal(await browser.evaluate("document.getElementById('holder-euclidean').getBoundingClientRect().height>0"),true);assert.deepEqual(await state(),before);
});
test('HW9 Cauchy browser isolation: old examples and resets keep the theory intact and the same six owned charts',async()=>{
  const theory=await text('cs-definitions')+await text('cs-proof')+await text('cs-pearson');const before=await state();
  for(const [id,expected]of [['linearPositive',1],['linearNegative',-1],['exact',0]]){
    await browser.set('quadratic-example',id);await browser.click('quadratic-load-example');const s=await state();near(s.q.comparison.pearson.r,expected);
    assert.deepEqual(s.p,before.p);assert.deepEqual(s.w,before.w);assert.deepEqual(s.t,before.t);assert.equal(s.charts.length,6);
  }
  await browser.set('quadratic-input','0,0\n1,NaN\n2,4');const previous=await state();await browser.click('quadratic-apply');assert.deepEqual(await state(),previous);
  for(const id of ['poisson-reset','interarrival-reset','arrival-reset','quadratic-reset'])await browser.click(id);
  const after=await state();near(after.w.summary.mean,.49823639127700176);near(after.t.summary.mean,2.5207876336337023);assert.equal(after.q.model.c,1);assert.equal(after.charts.length,6);
  assert.equal(await text('cs-definitions')+await text('cs-proof')+await text('cs-pearson'),theory);
});
test('HW9 Cauchy browser fallback: proof needs neither Chart.js nor application JavaScript; numeric fallback remains operational',async()=>{
  const proof=await text('cs-proof'),normalization=await text('cs-pearson');
  await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*cdn.jsdelivr.net*']});await openPage();
  assert.equal(await browser.evaluate('typeof Chart'),'undefined');assert.equal(await text('cs-proof'),proof);
  await browser.set('quadratic-example','noisy');await browser.click('quadratic-load-example');const a=await state();near(a.q.model.rSquared,187/259);assert.equal(a.charts,null);
  assert.ok((await text('quadratic-chart-warning')).includes('Chart.js is unavailable'));
  await browser.send('Network.setBlockedURLs',{urls:['*cdn.jsdelivr.net*','*homework-10/script.js*']});await openPage();
  assert.equal(await browser.evaluate('typeof PoissonQuadratic'),'undefined');assert.equal(await text('cs-proof'),proof);assert.equal(await text('cs-pearson'),normalization);
  await pointer('#holder-extension > summary');assert.equal(await browser.evaluate("document.getElementById('holder-extension').open"),true);
  await browser.send('Network.setBlockedURLs',{urls:[]});await openPage();assert.equal((await state()).charts.length,6);
});
for(const width of [320,768,1440])test(`HW9 Cauchy browser responsive: expanded proofs, all formulas and existing charts fit ${width}px`,async()=>{
  await browser.viewport(width);await browser.evaluate("document.getElementById('holder-extension').open=true;void 0");
  await browser.set('quadratic-example','noisy');await browser.click('quadratic-load-example');if(!await browser.evaluate("document.getElementById('quadratic-residuals').checked"))await browser.click('quadratic-residuals');
  const before=await state();await pointer('nav a[href="#cauchy-schwarz"]');
  const layout=await browser.evaluate(`(()=>{const w=document.documentElement.clientWidth;return{
    overflow:document.documentElement.scrollWidth>w,elements:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.left < -1||r.right>w+1||e.scrollWidth>e.clientWidth+1);}).map(e=>e.tagName+'#'+e.id),
    hidden:[...document.querySelectorAll('html,body,main,section,.formula')].some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX)),
    formulas:[...document.querySelectorAll('section[aria-labelledby="cauchy-schwarz"] .formula')].every(e=>e.getBoundingClientRect().height>0&&parseFloat(getComputedStyle(e).fontSize)>=14),
    finite:Object.values(Chart.instances).every(c=>c.data.datasets.every((_,i)=>c.getDatasetMeta(i).data.every(p=>p.skip||Number.isFinite(p.x)&&Number.isFinite(p.y))))};})()`);
  assert.deepEqual(layout,{overflow:false,elements:[],hidden:false,formulas:true,finite:true});assert.deepEqual(await state(),before);
  if(process.env.HW9_CAUCHY_SCREENSHOT_DIR){const directory=process.env.HW9_CAUCHY_SCREENSHOT_DIR;await mkdir(directory,{recursive:true});
    for(const id of ['cs-proof','cs-pearson','cs-examples','holder-extension']){
      await browser.evaluate(`document.getElementById('${id}').scrollIntoView();void 0`);const shot=await browser.send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(directory,`${id}-${width}.png`),Buffer.from(shot.data,'base64'));
    }
  }
});
