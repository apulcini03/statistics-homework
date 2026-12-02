import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { startBrowser } from './browser-helper.mjs';

let browser;
before(async()=>{browser=await startBrowser();await browser.navigate(9);});
after(async()=>{
  if(browser){await browser.close();assert.deepEqual(browser.exceptions,[],'No unhandled JavaScript exceptions');}
});
const load=async id=>{await browser.set('pearson-example',id);await browser.click('load-example');};
const apply=async input=>{await browser.set('dataset-input',input);await browser.click('apply-dataset');};
const scientific=()=>browser.evaluate(`['independence','conclusions'].map(id=>document.getElementById(id).parentElement.textContent)`);
const active=()=>browser.evaluate(`({data:CorrelationRegression.dataset,stats:CorrelationRegression.statistics,
  pearson:CorrelationRegression.pearson,forward:CorrelationRegression.regressionYOnX,inverse:CorrelationRegression.regressionXOnY,
  identity:CorrelationRegression.identity,chart:typeof Chart==='undefined'?null:(()=>{const c=Chart.getChart('dataset-scatter');
  return{id:c.id,count:Object.keys(Chart.instances).length,labels:c.data.datasets.map(d=>d.label)};})()})`);

test('HW8 scientific browser: complete accessible HTML blocks, readable formulas and exact numeric references',async()=>{
  await browser.waitFor("typeof Chart==='function' && !!Chart.getChart('dataset-scatter')");
  const state=await browser.evaluate(`({lang:document.documentElement.lang,
    headings:[...document.querySelectorAll('main section > h2')].map(e=>e.id),
    blocks:['independence-proof','nonlinear-counterexample','population-sample-distinction','population-regression-link','original-reference-scope']
      .map(id=>{const e=document.getElementById(id);return e&&e.closest('section')&&e.textContent.length>80;}),
    references:[...document.querySelectorAll('data[data-reference]')].map(e=>({key:e.dataset.reference,value:Number(e.value),display:e.textContent})),
    formulas:[...document.querySelectorAll('section[aria-labelledby="independence"] .formula')].map(e=>e.textContent),
    placeholders:document.querySelectorAll('.not-implemented').length,
    forbidden:document.querySelectorAll('section[aria-labelledby="independence"] input,section[aria-labelledby="conclusions"] canvas').length})`);
  assert.equal(state.lang,'en');assert.deepEqual(state.headings,
    ['assignment','dataset','pearson','regression-yx','regression-xy','identity','independence','conclusions']);
  assert.ok(state.blocks.every(Boolean));
  assert.equal(state.references.length,21);assert.equal(new Set(state.references.map(r=>r.key)).size,21);
  assert.ok(state.references.every(r=>Number.isFinite(r.value)&&r.display.length>0));
  assert.ok(state.formulas.some(f=>f.includes('P(X ∈ A, Y ∈ B)')));
  assert.ok(state.formulas.some(f=>f.includes('E[XY] = E[X]E[Y]')));
  assert.equal(state.placeholders,0);assert.equal(state.forbidden,0);
});

test('HW8 scientific browser: all four examples retain live statistics, both regressions and static original conclusions',async()=>{
  const prose=await scientific();
  for(const [id,r] of [['A',20/21],['B',1],['C',-1],['D',0],['A',20/21]]){
    await load(id);const state=await active();
    assert.ok(Math.abs(state.pearson.r-r)<1e-14);assert.equal(state.identity.status,'Verified');
    assert.equal(state.forward.status,'defined');assert.equal(state.inverse.status,'defined');
    assert.equal(state.chart.count,1);assert.deepEqual(state.chart.labels,['Active observations (X, Y)','OLS Y on X','OLS X on Y']);
    assert.deepEqual(await scientific(),prose);
    if(id==='D'){
      assert.equal(state.stats.Sxy,0);assert.equal(state.stats.varianceX,5/2);assert.equal(state.stats.varianceY,7/2);
      assert.equal(state.forward.b,0);assert.equal(state.inverse.d,0);
    }
  }
});

test('HW8 scientific browser: independent residual controls, manual data, invalid-input preservation and reset',async()=>{
  const prose=await scientific();
  await browser.click('show-residuals');await browser.click('show-horizontal-residuals');
  let state=await active();assert.equal(state.chart.labels.length,5);assert.equal(state.chart.count,1);
  await apply('-1,4\n3,-2');state=await active();assert.equal(state.stats.n,2);assert.equal(state.identity.status,'Verified');
  assert.ok(Math.abs(state.pearson.r+1)<1e-14);
  await apply('x,y\n0,1\nbad,2');assert.deepEqual(await active(),state);assert.deepEqual(await scientific(),prose);
  await apply('7,1\n7,3');state=await active();assert.equal(state.pearson.status,'undefined');
  assert.equal(state.forward.status,'undefined');assert.equal(state.inverse.status,'defined');assert.equal(state.identity.status,'Undefined');
  assert.deepEqual(await scientific(),prose);
  await browser.click('reset-dataset');state=await active();assert.equal(state.stats.n,8);assert.equal(state.identity.status,'Verified');
  assert.equal(state.chart.count,1);assert.equal(state.chart.labels.length,3);assert.deepEqual(await scientific(),prose);
});

test('HW8 scientific browser: completed proof and numerical experiments remain available without Chart.js',async()=>{
  const prose=await scientific();
  await browser.send('Network.enable');await browser.send('Network.setBlockedURLs',{urls:['*cdn.jsdelivr.net*']});await browser.navigate(9);
  assert.equal(await browser.evaluate('typeof Chart'),'undefined');assert.deepEqual(await scientific(),prose);
  await load('D');let state=await active();assert.equal(state.pearson.r,0);assert.equal(state.identity.status,'Verified');
  assert.equal(state.chart,null);assert.equal(state.stats.varianceY,7/2);
  await apply('-1,4\n3,-2');state=await active();assert.ok(Math.abs(state.pearson.r+1)<1e-14);
  assert.equal(state.forward.status,'defined');assert.equal(state.inverse.status,'defined');
  await browser.click('reset-dataset');assert.equal((await active()).stats.n,8);assert.deepEqual(await scientific(),prose);
  await browser.send('Network.setBlockedURLs',{urls:[]});await browser.navigate(9);
  await browser.waitFor("typeof Chart==='function' && !!Chart.getChart('dataset-scatter')");
});

for(const width of [320,768,1440]){
  test(`HW8 scientific browser: proof, counterexample, conclusions and existing tables fit ${width}px`,async()=>{
    await browser.viewport(width);
    for(const id of ['A','C','D']){
      await load(id);
      const state=await browser.evaluate(`(()=>{const width=document.documentElement.clientWidth;return{
        width,scroll:document.documentElement.scrollWidth,
        overflow:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&
          (r.left < -1||r.right>width+1||e.scrollWidth>e.clientWidth+1);}).map(e=>e.tagName+'#'+e.id),
        formulas:[...document.querySelectorAll('section[aria-labelledby="independence"] .formula,section[aria-labelledby="conclusions"] .formula')]
          .every(e=>{const s=getComputedStyle(e);return e.getBoundingClientRect().height>0&&s.visibility==='visible'&&Number.parseFloat(s.fontSize)>=12;}),
        clipping:[...document.querySelectorAll('section[aria-labelledby="independence"],section[aria-labelledby="conclusions"]')]
          .some(e=>['hidden','clip'].includes(getComputedStyle(e).overflowX))};})()`);
      assert.ok(state.scroll<=state.width,JSON.stringify(state));assert.deepEqual(state.overflow,[],id);
      assert.equal(state.formulas,true);assert.equal(state.clipping,false);
    }
  });
}
